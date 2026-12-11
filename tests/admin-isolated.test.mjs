import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { isolatedAdmin } from '../server/admin-isolated.mjs';
import { workerApi } from '../server/worker.mjs';

function fixture(){
  const sqlite=new DatabaseSync(':memory:');
  for(const name of ['0001_members.sql','0002_learning.sql','0003_initial_catalog.sql']) sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const db={prepare(sql){return {values:[],bind(...v){this.values=v;return this},async first(){return sqlite.prepare(sql).get(...this.values)??null},async all(){return {results:sqlite.prepare(sql).all(...this.values)}}}},async batch(ss){return Promise.all(ss.map(s=>s.all()))}};
  sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES (?,?,?,?,?,?,?)').run('owner','owner@example.test','測試','fake','admin',1,1);
  return {sqlite,env:{DB:db,ADMIN_EMAIL:'owner@example.test',ADMIN_ACCESS_AUD:'aud',ADMIN_ORIGIN:'https://admin.example.test'}};
}
const ctx=(email='owner@example.test',aud='aud')=>({access:{aud,getIdentity:async()=>({email})}});
const req=(path='/api/members',options={})=>new Request('https://admin.example.test'+path,options);

test('隔離服務逐請求檢查 Access、身分、啟用狀態及資料庫角色',async()=>{
  const {sqlite,env}=fixture();try{
    assert.equal((await isolatedAdmin(req(),env,{})).status,403);
    assert.equal((await isolatedAdmin(req(),env,ctx('other@example.test'))).status,403);
    assert.equal((await isolatedAdmin(req(),env,ctx('owner@example.test','wrong'))).status,403);
    assert.equal((await isolatedAdmin(req(),env,{access:{aud:'aud',getIdentity:async()=>{throw Error('expired')}}})).status,403);
    assert.equal((await isolatedAdmin(req('/'),env,ctx())).status,200);
    const res=await isolatedAdmin(req(),env,ctx());assert.equal(res.status,200);assert.doesNotMatch(await res.text(),/password_hash|fake/);
    assert.equal((await isolatedAdmin(req('/api/catalog'),env,ctx())).status,200);
    for(const role of ['student','instructor']){sqlite.prepare('UPDATE users SET role=?').run(role);for(const path of ['/api/members','/api/catalog','/api/role'])assert.equal((await isolatedAdmin(req(path,{method:path.endsWith('role')?'POST':'GET'}),env,ctx())).status,403)}
    sqlite.prepare("UPDATE users SET role='admin',active=0").run();assert.equal((await isolatedAdmin(req(),env,ctx())).status,403);
    sqlite.prepare('DELETE FROM users').run();assert.equal((await isolatedAdmin(req(),env,ctx())).status,403);
  }finally{sqlite.close()}
});

test('隔離服務預設拒絕寫入、未知物件及偽造標頭',async()=>{
  const {sqlite,env}=fixture();try{
    assert.equal((await isolatedAdmin(req('/api/members',{headers:{'Cf-Access-Authenticated-User-Email':'owner@example.test'}}),env,{})).status,403);
    for(const path of ['/api/category','/api/course','/api/role']) assert.equal((await isolatedAdmin(req(path,{method:'POST'}),env,ctx())).status,403);
    for(const path of ['/api/entitlements','/api/members/other']) assert.equal((await isolatedAdmin(req(path,{method:'POST'}),env,ctx())).status,404);
    assert.equal((await isolatedAdmin(req('/api/members/other'),env,ctx())).status,404);
    assert.equal((await isolatedAdmin(req(),{...env,ADMIN_ACCESS_AUD:''},ctx())).status,403);
  }finally{sqlite.close()}
});

test('隔離寫入檢查來源、角色、目標及動作，並保留稽核',async()=>{
  const {sqlite,env}=fixture();try{
    sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES (?,?,?,?,?,?,?)').run('learner','learner@example.test','測試學員','fake','student',1,1);
    const post=(path,body,headers={})=>req(path,{method:'POST',headers:{Origin:'https://admin.example.test','Content-Type':'application/json','X-PentaSkill-Client':'admin',...headers},body:JSON.stringify(body)});
    assert.equal((await isolatedAdmin(post('/api/category',{name:'測試分類'},{Origin:'https://evil.example'}),env,ctx())).status,403);
    assert.equal((await isolatedAdmin(post('/api/category',{name:'測試分類'},{'Sec-Fetch-Site':'cross-site'}),env,ctx())).status,403);
    assert.equal((await isolatedAdmin(post('/api/category',{name:'測試分類'},{'Content-Type':'text/plain'}),env,ctx())).status,415);
    assert.equal((await isolatedAdmin(post('/api/category',{name:'x'.repeat(9000)}),env,ctx())).status,413);
    assert.equal((await isolatedAdmin(post('/api/category',{id:'does-not-exist',name:'測試'}),env,ctx())).status,404);
    assert.equal((await isolatedAdmin(post('/api/course',{id:'does-not-exist',categoryId:'category-1'}),env,ctx())).status,404);
    assert.equal((await isolatedAdmin(post('/api/role',{userId:'learner',role:'admin'}),env,ctx())).status,400);
    assert.equal((await isolatedAdmin(post('/api/role',{userId:'owner',role:'student'}),env,ctx())).status,403);
    assert.equal((await isolatedAdmin(post('/api/role',{userId:'missing',role:'student'}),env,ctx())).status,404);
    assert.equal((await isolatedAdmin(post('/api/category',{name:'測試分類'}),env,ctx())).status,200);
    const category=sqlite.prepare('SELECT id FROM course_categories WHERE name=?').get('測試分類');
    const course={categoryId:category.id,title:'測試 AI 入門課程',price:'1800',coachingPrice:'5000',stage:'1',published:true};
    const created=await isolatedAdmin(post('/api/course',course),env,ctx());assert.equal(created.status,200);
    const {id}=await created.json();const original=JSON.parse(sqlite.prepare('SELECT data FROM courses WHERE id=?').get(id).data);original.customField='preserved';sqlite.prepare('UPDATE courses SET data=? WHERE id=?').run(JSON.stringify(original),id);
    assert.equal((await isolatedAdmin(post('/api/course',{...course,id,title:'更新後測試課程'}),env,ctx())).status,200);
    const updated=JSON.parse(sqlite.prepare('SELECT data FROM courses WHERE id=?').get(id).data);assert.equal(updated.title,'更新後測試課程');assert.equal(updated.customField,'preserved');
    assert.equal((await isolatedAdmin(post('/api/role',{userId:'learner',role:'instructor'}),env,ctx())).status,200);
    assert.equal(sqlite.prepare('SELECT role FROM users WHERE id=?').get('learner').role,'instructor');
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM admin_audit').get().n,4);
    for(const role of ['student','instructor']) {
      sqlite.prepare('UPDATE users SET role=? WHERE id=?').run(role,'owner');
      for(const [path,body] of [['/api/category',{name:'越權'}],['/api/course',course],['/api/role',{userId:'learner',role:'student'}]]) assert.equal((await isolatedAdmin(post(path,body),env,ctx())).status,403);
    }
  }finally{sqlite.close()}
});

test('舊管理命名空間可用開關整體關閉，其他 API 保持運作',async()=>{
  const store={db:{},userFromToken:async()=>null};
  for(const path of ['/api/admin','/api/admin/','/api/admin/status','/api/admin/members','/api/admin/catalog','/api/admin/category','/api/admin/course','/api/admin/role','/api/admin/unknown']) for(const method of ['GET','POST']) assert.equal((await workerApi(req(path,{method}),store,{LEGACY_ADMIN_DISABLED:'true'})).status,404);
  assert.equal((await workerApi(req('/api/auth/session'),store,{LEGACY_ADMIN_DISABLED:'true'})).status,200);
});
