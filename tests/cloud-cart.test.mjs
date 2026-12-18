import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {workerApi} from '../server/worker.mjs';
import {AuthError} from '../server/auth-core.mjs';

test('雲端購物車跨工作階段保存、隔離帳號並以課程現價顯示',async()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    sql.exec('PRAGMA foreign_keys=ON');for(const f of ['0001_members.sql','0002_learning.sql','0003_initial_catalog.sql','0014_cloud_cart.sql'])sql.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
    for(const id of ['a','b'])sql.prepare("INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES(?,?,?,?, 'student',1,0)").run(id,id+'@example.test',id,'fake');
    const db={prepare(query){return {values:[],bind(...v){this.values=v;return this},async all(){return {results:sql.prepare(query).all(...this.values)}},async run(){sql.prepare(query).run(...this.values);return {success:true}}}},async batch(stmts){sql.exec('BEGIN');try{const result=[];for(const s of stmts)result.push(await s.all());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
    const store={db,async requireRole(token){if(!['a','a2','b'].includes(token))throw new AuthError('請先登入',401);return {id:token==='a2'?'a':token}}};
    const env={CLOUD_PREVIEW:'true',CLOUD_CART_ENABLED:'true'};
    const req=(token,body,origin='https://test.example')=>new Request('https://test.example/api/cart',{method:body?'POST':'GET',headers:{Cookie:token?'__Host-pentaskill_session='+token:'',...(body?{Origin:origin,'Content-Type':'application/json','X-PentaSkill-Client':'web'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    assert.equal((await workerApi(req(''),store,env)).status,401);
    assert.equal((await workerApi(req('a'),store,{})).status,503);
    assert.equal((await workerApi(req('a',{courseId:'ai-starter',kind:'recorded',selected:true},'https://evil.example'),store,env)).status,403);
    const item={courseId:'ai-starter',kind:'recorded',selected:true};
    assert.equal((await workerApi(req('a',item),store,env)).status,200);
    assert.equal((await workerApi(req('a',item),store,env)).status,200);
    assert.equal((await (await workerApi(req('a2'),store,env)).json()).items.length,1);
    assert.deepEqual((await (await workerApi(req('b'),store,env)).json()).items,[]);
    const data=JSON.parse(sql.prepare("SELECT data FROM courses WHERE id='ai-starter'").get().data);data.price=1234;sql.prepare("UPDATE courses SET data=? WHERE id='ai-starter'").run(JSON.stringify(data));
    assert.equal((await (await workerApi(req('a2'),store,env)).json()).items[0].amount,1234);
    assert.equal((await workerApi(req('b',{...item,selected:false}),store,env)).status,200);
    assert.equal((await (await workerApi(req('a'),store,env)).json()).items.length,1);
    assert.equal((await workerApi(req('a2',{...item,selected:false}),store,env)).status,200);
    assert.deepEqual((await (await workerApi(req('a'),store,env)).json()).items,[]);
    assert.equal((await workerApi(req('a',{...item,amount:1}),store,env)).status,400);
  }finally{sql.close()}
});
