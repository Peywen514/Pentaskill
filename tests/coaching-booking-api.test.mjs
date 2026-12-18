import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {AuthError} from '../server/auth-core.mjs';
import {workerApi} from '../server/worker.mjs';
import {previewAdmin} from '../server/cloud-preview-admin.mjs';
import {Script} from 'node:vm';
import {coachingAdminJs} from '../server/coaching-admin-ui.mjs';

test('隔離個教排班及預約 API 限定管理員與各學員本人',async()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    sql.exec('PRAGMA foreign_keys=ON');for(const f of ['0001_members.sql','0002_learning.sql','0009_coaching_credit_ledger.sql','0011_coaching_bookings.sql','0012_coaching_credit_lots.sql','0015_coaching_slots.sql'])sql.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
    for(const [id,role] of [['admin','admin'],['teacher','instructor'],['a','student'],['b','student']])sql.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES(?,?,?,?,?,1,0)').run(id,id+'@example.test',id,'fake',role);
    const db={prepare(query){return {values:[],bind(...v){this.values=v;return this},async first(){return sql.prepare(query).get(...this.values)??null},async all(){return {results:sql.prepare(query).all(...this.values)}}}},async batch(stmts){sql.exec('BEGIN');try{const results=[];for(const s of stmts)results.push(await s.all());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}};
    const actor={aud:'aud',getIdentity:async()=>({email:'admin@example.test'})},other={aud:'aud',getIdentity:async()=>({email:'b@example.test'})};
    const adminEnv={DB:db,ADMIN_EMAIL:'admin@example.test',ADMIN_ACCESS_AUD:'aud',ADMIN_ORIGIN:'https://admin.example',CLOUD_PREVIEW:'true',COACHING_BOOKINGS_ENABLED:'true'};
    const siteEnv={CLOUD_PREVIEW:'true',COACHING_BOOKINGS_ENABLED:'true'},store={db,async requireRole(token){if(!['a','b'].includes(token))throw new AuthError('請先登入',401);return {id:token}}};
    const adminReq=(path,body,origin='https://admin.example')=>new Request('https://admin.example'+path,{method:body?'POST':'GET',...(body?{headers:{Origin:origin,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(body)}:{})});
    const siteReq=(path,who,body)=>new Request('https://site.example'+path,{method:body?'POST':'GET',headers:{Cookie:who?'__Host-pentaskill_session='+who:'',...(body?{Origin:'https://site.example','Content-Type':'application/json','X-PentaSkill-Client':'web'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const startsAt=Math.ceil((Date.now()+80*3600000)/3600000)*3600000,slot={instructorId:'teacher',startsAt,enabled:true};
    new Script(coachingAdminJs);
    const page=await (await previewAdmin(adminReq('/'),adminEnv,{access:actor})).text();assert.match(page,/個教排班與預約/);
    const closed=await (await previewAdmin(adminReq('/'),{...adminEnv,COACHING_BOOKINGS_ENABLED:'false'},{access:actor})).text();assert.doesNotMatch(closed,/個教排班與預約/);
    assert.equal((await previewAdmin(adminReq('/api/coaching/slot',slot),adminEnv,{access:other})).status,403);
    assert.equal((await previewAdmin(adminReq('/api/coaching/slot',slot,'https://evil.example'),adminEnv,{access:actor})).status,403);
    assert.equal((await previewAdmin(adminReq('/api/coaching/slot',slot),{...adminEnv,COACHING_BOOKINGS_ENABLED:'false'},{access:actor})).status,503);
    assert.equal((await previewAdmin(adminReq('/api/coaching/slot',slot),adminEnv,{access:actor})).status,200);
    assert.equal((await workerApi(siteReq('/api/coaching/slots',''),store,siteEnv)).status,401);
    assert.equal((await workerApi(siteReq('/api/coaching/slots','a'),store,{})).status,503);
    assert.equal((await (await workerApi(siteReq('/api/coaching/slots','a'),store,siteEnv)).json()).slots.length,1);
    sql.prepare("INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,reason,created_at) VALUES('grant','a','grant',1,'order','合成',?)").run(Date.now());
    sql.prepare("INSERT INTO coaching_credit_lots VALUES('grant',?)").run(startsAt+86400000);
    const response=await workerApi(siteReq('/api/coaching/reserve','a',{instructorId:'teacher',startsAt,topic:'合成上課內容'}),store,siteEnv);assert.equal(response.status,200);const booking=await response.json();
    assert.equal((await (await workerApi(siteReq('/api/coaching/slots','a'),store,siteEnv)).json()).slots.length,0);
    assert.equal((await (await workerApi(siteReq('/api/coaching/bookings','a'),store,siteEnv)).json()).bookings.length,1);
    assert.equal((await (await workerApi(siteReq('/api/coaching/bookings','b'),store,siteEnv)).json()).bookings.length,0);
    assert.equal((await workerApi(siteReq('/api/coaching/cancel','b',{id:booking.id}),store,siteEnv)).status,409);
    assert.equal((await previewAdmin(adminReq('/api/coaching/bookings'),adminEnv,{access:actor})).status,200);
    assert.equal((await workerApi(siteReq('/api/coaching/cancel','a',{id:booking.id}),store,siteEnv)).status,200);
    assert.equal((await (await workerApi(siteReq('/api/coaching/slots','a'),store,siteEnv)).json()).slots.length,1);
  }finally{sql.close()}
});
