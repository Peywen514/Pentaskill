// Run only against scripts/admin-preview.mjs: its database is synthetic and in memory.
import assert from 'node:assert/strict';
const origin='http://127.0.0.1:4175';
const role=process.argv[2];
if(!['admin','instructor'].includes(role))throw Error('Specify admin or instructor');
async function request(path,body){
  const response=await fetch(origin+path,body?{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(body)}:{});
  const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;
}
const endpoint=role==='admin'?'/api/course':'/api/instructor/course';
const catalogPath=role==='admin'?'/api/catalog':'/api/instructor/catalog';
const initial=await request(catalogPath);
const outline=[{id:'smoke-unit',title:'測試單元',chapters:[{id:'smoke-chapter',title:'測試章節'}]}];
const course={title:'本機流程測試課程',categoryId:initial.categories[0].id,stage:0,details:{description:'本機測試'},outline,...(role==='admin'?{price:100,coachingPrice:200,published:false}:{})};
const {id}=await request(endpoint,course);
let saved=(await request(catalogPath)).courses.find(item=>item.id===id);
assert.deepEqual(saved.courseUnits,outline);
if(role==='instructor')assert.doesNotMatch(JSON.stringify(saved),/price|coachingPrice/i);
const changed=[{...outline[0],title:'更新單元',chapters:[{...outline[0].chapters[0],title:'更新章節'}]}];
await request(endpoint,role==='admin'?{...saved,outline:changed}:{id,revision:saved.revision,title:saved.title,categoryId:saved.categoryId,stage:saved.stage,details:{},outline:changed});
saved=(await request(catalogPath)).courses.find(item=>item.id===id);
assert.deepEqual(saved.courseUnits,changed);
console.log(`${role}: course creation and outline update passed against in-memory preview`);
