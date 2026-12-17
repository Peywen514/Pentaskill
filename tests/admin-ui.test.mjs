import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { html, js } from '../server/admin-isolated-ui.mjs';

test('課程分類選單可新增分類，保留未儲存課程內容且不重複提交',async()=>{
  assert.doesNotMatch(html,/<h2>課程分類<\/h2>/);assert.match(html,/id="new-category-fields"/);
  const nodes=new Map();
  const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',disabled:false,value:'',addEventListener(type,fn){this[type]=fn},replaceChildren(){},append(){},scrollIntoView(){},focus(){}});return nodes.get(id)};
  const search=node('search');search.elements={search:{value:''},role:{value:''}};
  const course=node('course');course.elements={categoryId:node('category-select'),instructorId:{value:'',disabled:true},title:{value:'未儲存課程'}};
  let resolveWrite,posts=0,catalogs=0;
  const fetch=async path=>{
    if(path==='/api/category'){posts++;await new Promise(resolve=>{resolveWrite=resolve});return {ok:true,json:async()=>({id:'new'})}}
    if(path==='/api/catalog'){catalogs++;return {ok:true,json:async()=>({categories:[],courses:[]})}}
    return {ok:true,json:async()=>({total:0,pageSize:25,members:[]})};
  };
  vm.runInNewContext(js,{document:{getElementById:node,createElement:()=>({append(){}})},fetch,URLSearchParams,Intl,confirm:()=>true});
  course.elements.categoryId.value='__new_category__';course.elements.categoryId.change();assert.equal(node('new-category-fields').hidden,false);
  node('new-category-name').value='測試分類';const pending=node('new-category-save').click();
  assert.equal(node('new-category-save').disabled,true);
  await node('new-category-save').click();
  assert.equal(posts,1);
  resolveWrite();await pending;
  assert.equal(course.elements.title.value,'未儲存課程');assert.equal(course.elements.categoryId.value,'new');assert.equal(node('new-category-fields').hidden,true);
  assert.equal(catalogs,2);
});

test('課程儲存期間拒絕重複送出與切換表單',async()=>{
  const nodes=new Map();
  const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',disabled:false,value:'',addEventListener(type,fn){this[type]=fn},replaceChildren(){},append(){},scrollIntoView(){}});return nodes.get(id)};
  node('search').elements={search:{value:''},role:{value:''}};
  const category=node('category');category.elements={name:{value:''}};
  const form=node('course'),fields=['title','categoryId','stage','price','coachingPrice','published','subtitle','description','instructor','duration','lessons','instructorId','confirmPricing'];
  const values=['測試課程名稱','cat','0','100','200','false','','','','','','',''];
  const controls=fields.map((name,i)=>({value:values[i],disabled:false,...(['categoryId','instructorId'].includes(name)?{replaceChildren(){},append(){},addEventListener(){}}:{})}));
  for(let i=0;i<fields.length;i++)controls[fields[i]]=controls[i];
  form.elements=controls;let resets=0;form.reset=()=>{resets++};
  controls.description.value='課程介紹';controls.lessons.value='3';let resolveWrite,posts=0,sent;
  const fetch=async (path,options)=>{
    if(path==='/api/course'){posts++;sent=JSON.parse(options.body);await new Promise(resolve=>{resolveWrite=resolve});return {ok:true,json:async()=>({id:'new'})}}
    if(path==='/api/instructors')return {ok:true,json:async()=>({instructors:[]})};
    if(path==='/api/catalog')return {ok:true,json:async()=>({categories:[],courses:[{title:'測試課程名稱',category:'分類',price:100,coachingPrice:200,published:false}]})};
    return {ok:true,json:async()=>({total:0,pageSize:25,members:[]})};
  };
  const createElement=()=>({append(){},addEventListener(){}});
  vm.runInNewContext(js,{document:{getElementById:node,createElement},fetch,URLSearchParams,Intl,confirm:()=>true});
  const event={currentTarget:form,preventDefault(){}};
  const pending=form.submit(event);
  await form.submit(event);node('new-course').click();node('cancel-edit').click();
  assert.equal(posts,1);assert.deepEqual(sent.details,{description:'課程介紹'});assert.equal(resets,0);assert.ok(controls.every(control=>control.disabled));
  resolveWrite();await pending;
  assert.equal(resets,1);assert.ok(controls.every(control=>!control.disabled));
  assert.equal(node('catalog-message').textContent,'課程已儲存。');
});

test('會員搜尋較慢的舊回應不覆蓋新搜尋結果',async()=>{
  const nodes=new Map();
  const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',disabled:false,value:'',addEventListener(type,fn){this[type]=fn},replaceChildren(){},append(){},scrollIntoView(){}});return nodes.get(id)};
  const search=node('search');search.elements={search:{value:''},role:{value:''}};
  node('course').elements={categoryId:{value:'',replaceChildren(){},append(){},addEventListener(){}},instructorId:{value:'',disabled:true}};
  node('category').elements={name:{value:''}};
  const requests=[];
  const fetch=async path=>{
    if(path.startsWith('/api/members?'))return new Promise(resolve=>requests.push(resolve));
    return {ok:true,json:async()=>({categories:[],courses:[]})};
  };
  vm.runInNewContext(js,{document:{getElementById:node,createElement:()=>({append(){},addEventListener(){}})},fetch,URLSearchParams,Intl,confirm:()=>true});
  search.elements.search.value='new';search.submit({preventDefault(){}});
  assert.equal(requests.length,2);
  requests[1]({ok:true,json:async()=>({total:7,pageSize:25,members:[]})});
  await new Promise(resolve=>setImmediate(resolve));
  requests[0]({ok:true,json:async()=>({total:99,pageSize:25,members:[]})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(node('member-page').textContent,'第 1 頁，共 7 位');
});

test('新增會員表單送出一次並在成功後清除密碼',async()=>{
  assert.match(html,/id="member-create"/);
  const nodes=new Map();
  const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',disabled:false,value:'',addEventListener(type,fn){this[type]=fn},replaceChildren(){},append(){},scrollIntoView(){}});return nodes.get(id)};
  const search=node('search');search.elements={search:{value:''},role:{value:''}};search.reset=()=>{};
  node('course').elements={categoryId:{value:'',replaceChildren(){},append(){},addEventListener(){}},instructorId:{value:'',disabled:true}};node('category').elements={name:{value:''}};
  const form=node('member-create'),fields=['name','email','role','password'],values=['測試會員','test@example.test','student','synthetic-password'];
  const controls=fields.map((name,i)=>({value:values[i],disabled:false}));for(let i=0;i<fields.length;i++)controls[fields[i]]=controls[i];
  const button={disabled:false};controls.push(button);form.elements=controls;form.querySelector=()=>button;form.reset=()=>{controls.password.value=''};
  let resolveWrite,posts=0;
  const fetch=async path=>{
    if(path==='/api/member'){posts++;await new Promise(resolve=>{resolveWrite=resolve});return {ok:true,json:async()=>({id:'new'})}}
    if(path==='/api/catalog')return {ok:true,json:async()=>({categories:[],courses:[]})};
    return {ok:true,json:async()=>({total:0,pageSize:25,members:[]})};
  };
  vm.runInNewContext(js,{document:{getElementById:node,createElement:()=>({append(){},addEventListener(){}})},fetch,URLSearchParams,Intl,confirm:()=>true});
  const event={currentTarget:form,preventDefault(){}};const pending=form.submit(event);await form.submit(event);
  assert.equal(posts,1);assert.equal(button.disabled,true);resolveWrite();await pending;
  assert.equal(controls.password.value,'');assert.equal(button.disabled,false);assert.match(node('member-create-message').textContent,/會員已建立/);
});

test('會員編輯帶入資料並提交四項欄位與原始版本',async()=>{
  assert.match(html,/id="member-edit"/);
  const make=()=>({textContent:'',disabled:false,value:'',children:[],addEventListener(type,fn){this[type]=fn},replaceChildren(){this.children=[]},append(child){this.children.push(child)},scrollIntoView(){}});
  const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,make());return nodes.get(id)};
  node('search').elements={search:{value:''},role:{value:''}};node('course').elements={categoryId:make(),instructorId:make()};node('category').elements={name:{value:''}};
  const form=node('member-edit'),fields=['name','email','role','active'],controls=fields.map(()=>({value:'',disabled:false}));for(let i=0;i<fields.length;i++)controls[fields[i]]=controls[i];form.elements=controls;
  const member={id:'student',name:'測試會員',email:'student@example.test',role:'student',active:true,emailVerified:false};let sent;
  const fetch=async(path,options)=>{
    if(path==='/api/member/update'){sent=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true})}}
    if(path==='/api/catalog')return {ok:true,json:async()=>({categories:[],courses:[]})};
    return {ok:true,json:async()=>({total:1,pageSize:25,members:[member]})};
  };
  vm.runInNewContext(js,{document:{getElementById:node,createElement:make},fetch,URLSearchParams,Intl,confirm:()=>true});
  await new Promise(resolve=>setImmediate(resolve));
  const editButton=node('members').children[0].children[4].children[0];assert.equal(editButton.textContent,'編輯');await editButton.click();
  assert.equal(controls.name.value,'測試會員');assert.equal(controls.active.value,'true');
  controls.name.value='更新會員';controls.email.value='new@example.test';controls.role.value='instructor';controls.active.value='false';
  await form.submit({currentTarget:form,preventDefault(){}});
  assert.deepEqual(sent,{userId:'student',name:'更新會員',email:'new@example.test',role:'instructor',active:false,expected:{name:member.name,email:member.email,role:member.role,active:true,emailVerified:false}});
  assert.equal(node('member-edit-panel').open,false);assert.equal(node('member-message').textContent,'會員資料已更新。');
});

test('課程編輯僅提交使用者修改過的詳細欄位',async()=>{
  const make=()=>({textContent:'',disabled:false,value:'',children:[],addEventListener(type,fn){this[type]=fn},replaceChildren(){this.children=[]},append(child){this.children.push(child)},scrollIntoView(){}});
  const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,make());return nodes.get(id)};
  node('search').elements={search:{value:''},role:{value:''}};node('category').elements={name:{value:''}};
  const form=node('course'),fields=['title','categoryId','stage','price','coachingPrice','published','subtitle','description','instructor','duration','lessons','instructorId','confirmPricing'];
  const controls=fields.map(()=>{const control=make();let value='';Object.defineProperty(control,'value',{get:()=>value,set:v=>{value=String(v)}});return control});for(let i=0;i<fields.length;i++)controls[fields[i]]=controls[i];form.elements=controls;form.reset=()=>{};
  const course={id:'course',title:'原本測試課程',categoryId:'cat',category:'分類',stage:0,price:100,coachingPrice:200,published:false,subtitle:'原副標',description:'原介紹',instructor:'原講師',duration:'三小時',lessons:12,revision:'revision'};let sent;
  const fetch=async(path,options)=>{
    if(path==='/api/course'){sent=JSON.parse(options.body);return {ok:true,json:async()=>({id:'course'})}}
    if(path==='/api/catalog')return {ok:true,json:async()=>({categories:[],courses:[course]})};
    if(path==='/api/instructors')return {ok:true,json:async()=>({instructors:[]})};
    return {ok:true,json:async()=>({total:0,pageSize:25,members:[]})};
  };
  let sequence=0;vm.runInNewContext(js,{document:{getElementById:node,createElement:make},fetch,URLSearchParams,Intl,confirm:()=>true,crypto:{randomUUID:()=>`test-id-${++sequence}`}});
  await new Promise(resolve=>setImmediate(resolve));await node('courses').children[0].children[4].children[0].click();
  assert.equal(controls.subtitle.value,'原副標');assert.equal(controls.description.value,'原介紹');
  controls.description.value='新介紹';node('add-unit').click();
  let chapter=node('course-outline').children[0],chapterTitle=chapter.children[0].children[0];chapterTitle.value='第一章';chapterTitle.input();await chapter.children[1].click();
  chapter=node('course-outline').children[0];const unitTitle=chapter.children[1].children[0];unitTitle.value='第一單元';unitTitle.input();
  await form.submit({currentTarget:form,preventDefault(){}});
  assert.deepEqual(sent.details,{description:'新介紹'});
  assert.deepEqual(sent.outline,[{id:'test-id-1',title:'第一章',chapters:[{id:'test-id-2',title:'第一單元'}]}]);
});

test('管理員可明確指派既有課程給啟用講師',async()=>{
  const make=()=>({textContent:'',disabled:false,value:'',children:[],addEventListener(type,fn){this[type]=fn},replaceChildren(){this.children=[]},append(...children){this.children.push(...children)},scrollIntoView(){}});
  const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,make());return nodes.get(id)};
  node('search').elements={search:{value:''},role:{value:''}};node('category').elements={name:{value:''}};
  const form=node('course'),fields=['title','categoryId','stage','price','coachingPrice','published','subtitle','description','instructor','duration','lessons','instructorId','confirmPricing'];
  const controls=fields.map(()=>{const item=make();let value='';Object.defineProperty(item,'value',{get:()=>value,set:v=>{value=String(v)}});return item});for(let i=0;i<fields.length;i++)controls[fields[i]]=controls[i];form.elements=controls;form.reset=()=>{};
  const course={id:'course',title:'既有測試課程',categoryId:'cat',category:'分類',stage:0,price:100,coachingPrice:200,published:false,pricingPending:true,revision:'rev'};let sent;
  const fetch=async(path,options)=>{
    if(path==='/api/course'){sent=JSON.parse(options.body);return {ok:true,json:async()=>({id:'course'})}}
    if(path==='/api/instructors')return {ok:true,json:async()=>({instructors:[{id:'teacher',name:'測試講師'}]})};
    if(path==='/api/catalog')return {ok:true,json:async()=>({categories:[],courses:[course]})};
    return {ok:true,json:async()=>({total:0,pageSize:25,members:[]})};
  };
  vm.runInNewContext(js,{document:{getElementById:node,createElement:make},fetch,URLSearchParams,Intl,confirm:()=>true});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(node('courses').children[0].children[2].textContent,'待確認');await node('courses').children[0].children[4].children[0].click();assert.equal(controls.instructorId.value,'');assert.equal(node('confirm-pricing-label').hidden,false);
  controls.instructorId.value='teacher';controls.confirmPricing.checked=true;await form.submit({currentTarget:form,preventDefault(){}});assert.equal(sent.instructorId,'teacher');assert.equal(sent.confirmPricing,true);
});
