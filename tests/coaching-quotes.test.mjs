import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createCoachingQuote,getCoachingQuote,revokeCoachingQuote} from '../server/coaching-quotes.mjs';
import {isolatedAdmin} from '../server/admin-isolated.mjs';
import {workerApi} from '../server/worker.mjs';
import {Script} from 'node:vm';
import {quoteJs} from '../server/coaching-quote-ui.mjs';
import {previewAdmin} from '../server/cloud-preview-admin.mjs';

test('報價後台腳本語法正確',()=>{new Script(quoteJs)});

test('專屬報價綁定學員，檢查效期與撤銷，且寫入前確認管理員身分',async()=>{
  const sqlite=new DatabaseSync(':memory:');
  try{
    sqlite.exec('PRAGMA foreign_keys=ON');
    for(const f of ['0001_members.sql','0002_learning.sql','0003_initial_catalog.sql','0007_finance.sql','0008_coaching_quotes.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
    for(const [id,email,role] of [['admin','a@example.test','admin'],['one','one@example.test','student'],['two','two@example.test','student']])sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES (?,?,?,?,?,1,0)').run(id,email,id,'fake',role);
    const db={prepare(sql){return {values:[],bind(...values){this.values=values;return this},async first(){return sqlite.prepare(sql).get(...this.values)??null},async all(){return {results:sqlite.prepare(sql).all(...this.values)}}}},async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.all());sqlite.exec('COMMIT');return results}catch(error){sqlite.exec('ROLLBACK');throw error}}};
    const actor={id:'admin',email:'a@example.test'},input={userId:'one',courseId:'ai-starter',description:'錄播及個別指導',amount:5000,credits:3,expiresAt:2000};
    const adminEnv={DB:db,ADMIN_EMAIL:actor.email,ADMIN_ACCESS_AUD:'aud',ADMIN_ORIGIN:'https://admin.example.test'};
    const context={access:{aud:'aud',getIdentity:async()=>({email:actor.email})}};
    const previewEnv={...adminEnv,QUOTE_SITE_ORIGIN:'https://student.example.test'};
    assert.equal((await previewAdmin(reqForPreview('/'),previewEnv,{})).status,403);
    assert.equal((await previewAdmin(reqForPreview('/'),previewEnv,{access:{aud:'wrong',getIdentity:async()=>({email:actor.email})}})).status,403);
    assert.equal((await previewAdmin(reqForPreview('/'),previewEnv,context)).status,200);
    assert.equal((await previewAdmin(reqForPreview('/api/course-video/upload'),previewEnv,context)).status,404);
    assert.equal((await previewAdmin(new Request('https://admin.example.test/api/finance/record',{method:'POST',headers:{Origin:'https://evil.example','Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:'{}'}),previewEnv,context)).status,403);
    assert.equal((await previewAdmin(reqForPreview('/api/finance?month=2026-12'),previewEnv,context)).status,200);
    const createReq=origin=>new Request('https://admin.example.test/api/coaching-quote/create',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify({...input,expiresAt:Date.now()+60000})});
    const listReq=new Request('https://admin.example.test/api/coaching-quote/list');
    assert.equal((await isolatedAdmin(listReq,adminEnv,context)).status,503);
    assert.equal((await isolatedAdmin(listReq,{...adminEnv,COACHING_QUOTES_ENABLED:'true'},{access:{aud:'aud',getIdentity:async()=>({email:'other@example.test'})}})).status,403);
    assert.equal((await isolatedAdmin(createReq(adminEnv.ADMIN_ORIGIN),adminEnv,context)).status,503);
    assert.equal((await isolatedAdmin(createReq('https://evil.example'),{...adminEnv,COACHING_QUOTES_ENABLED:'true'},context)).status,403);
    await assert.rejects(createCoachingQuote(db,actor,{...input,amount:0},1000));
    const quote=await createCoachingQuote(db,actor,input,1000);
    const listed=await (await isolatedAdmin(listReq,{...adminEnv,COACHING_QUOTES_ENABLED:'true',QUOTE_SITE_ORIGIN:'https://student.example.test'},context)).json();
    assert.equal(listed.siteOrigin,'https://student.example.test');assert.equal(listed.quotes[0].userName,'one');assert.equal(listed.quotes[0].status,'expired');
    assert.equal((await getCoachingQuote(db,{id:'one'},quote.id,1001)).amount,5000);
    const store={db,requireRole:async()=>({id:'two'})};
    const quoteReq=new Request('https://site.example.test/api/coaching-quote?id='+quote.id);
    assert.equal((await workerApi(quoteReq,store,{})).status,503);
    assert.equal((await workerApi(quoteReq,store,{COACHING_QUOTES_ENABLED:'true'})).status,404);
    await assert.rejects(getCoachingQuote(db,{id:'two'},quote.id,1001));
    await assert.rejects(getCoachingQuote(db,{id:'one'},quote.id,2000));
    sqlite.prepare("UPDATE users SET role='student' WHERE id='admin'").run();
    await assert.rejects(revokeCoachingQuote(db,actor,quote.id,1200));
    await assert.rejects(createCoachingQuote(db,actor,input,1000));
    sqlite.prepare("UPDATE users SET role='admin' WHERE id='admin'").run();
    await revokeCoachingQuote(db,actor,quote.id,1200);
    const revoked=await (await isolatedAdmin(listReq,{...adminEnv,COACHING_QUOTES_ENABLED:'true'},context)).json();assert.equal(revoked.quotes[0].status,'revoked');
    await assert.rejects(getCoachingQuote(db,{id:'one'},quote.id,1201));
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM admin_audit').get().n,2);
  }finally{sqlite.close()}
});
function reqForPreview(path){return new Request('https://admin.example.test'+path)}
