import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { html,js } from '../server/instructor-isolated-ui.mjs';

test('講師介面建立課程、章節與單元，畫面與請求不包含價格欄位',async()=>{
  assert.doesNotMatch(html,/price|coachingPrice|價格|會員管理/i);
  const make=()=>({textContent:'',disabled:false,value:'',children:[],addEventListener(type,fn){this[type]=fn},replaceChildren(){this.children=[]},append(...children){this.children.push(...children)},scrollIntoView(){}});
  const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,make());return nodes.get(id)};
  const form=node('course'),fields=['title','categoryId','stage','subtitle','description','duration','lessons'];
  const controls=fields.map(()=>make());for(let i=0;i<fields.length;i++)controls[fields[i]]=controls[i];form.elements=controls;form.reset=()=>{};
  let sent,sequence=0;
  const fetch=async(path,options)=>{
    if(path==='/api/instructor/course'){sent=JSON.parse(options.body);return {ok:true,json:async()=>({id:'course'})}}
    return {ok:true,json:async()=>({categories:[{id:'cat',name:'分類'}],courses:[]})};
  };
  vm.runInNewContext(js,{document:{getElementById:node,createElement:make},fetch,crypto:{randomUUID:()=>`id-${++sequence}`}});
  await new Promise(resolve=>setImmediate(resolve));node('new').click();
  controls.title.value='測試講師課程';controls.categoryId.value='cat';controls.stage.value='0';
  node('add-unit').click();let chapter=node('outline').children[0],title=chapter.children[0].children[0];title.value='第一章';title.input();chapter.children[1].click();
  chapter=node('outline').children[0];const unit=chapter.children[1].children[0];unit.value='第一單元';unit.input();
  await form.submit({currentTarget:form,preventDefault(){}});
  assert.deepEqual(sent.outline,[{id:'id-1',title:'第一章',chapters:[{id:'id-2',title:'第一單元'}]}]);
  assert.doesNotMatch(JSON.stringify(sent),/price|coachingPrice/i);assert.equal(node('editor').hidden,true);
});
