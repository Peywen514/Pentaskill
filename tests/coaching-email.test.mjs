import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {processCoachingEmails} from '../server/coaching-email.mjs';

function fixture(){
  const sql=new DatabaseSync(':memory:');sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT,role TEXT,active INTEGER,email_verified INTEGER); INSERT INTO users VALUES('teacher','teacher@example.test','instructor',1,1),('student','student@example.test','student',1,1)");
  for(const f of ['0011_coaching_bookings.sql','0016_coaching_notifications.sql','0017_coaching_email_outbox.sql'])sql.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
  sql.exec("INSERT INTO coaching_bookings VALUES('booking','student','teacher',1800000000000,'私人內容','reserved',1,1); INSERT INTO coaching_notifications VALUES('notice','booking','teacher','instructor','reserved',10,NULL)");
  const db={prepare(query){return {values:[],bind(...v){this.values=v;return this},async first(){return sql.prepare(query).get(...this.values)??null},async all(){return {results:sql.prepare(query).all(...this.values)}}}},async batch(stmts){sql.exec('BEGIN');try{const result=[];for(const s of stmts)result.push(await s.all());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
  return {sql,db};
}
const env=send=>({CLOUD_PREVIEW:'true',COACHING_BOOKINGS_ENABLED:'true',COACHING_EMAIL_ENABLED:'true',COACHING_EMAIL_TEST_RECIPIENTS:'teacher@example.test,admin@example.test',COACHING_EMAIL_FROM:'sender@example.test',COACHING_EMAIL_SITE_ORIGIN:'https://preview.example.test',EMAIL:{send}});

test('郵件僅允許測試收件者與已驗證帳號，成功後不重複寄送',async()=>{
  const {sql,db}=fixture();try{
    const sent=[],config=env(async message=>{sent.push(message);return {messageId:'synthetic-id'}});
    assert.equal((await processCoachingEmails(db,{...config,COACHING_EMAIL_ENABLED:'false'},100)).disabled,true);assert.equal(sent.length,0);
    assert.equal((await processCoachingEmails(db,{...config,COACHING_EMAIL_TEST_RECIPIENTS:''},100)).disabled,true);assert.equal(sent.length,0);
    await processCoachingEmails(db,config,100);await processCoachingEmails(db,config,200);
    assert.equal(sent.length,1);assert.equal(sent[0].to,'teacher@example.test');assert.doesNotMatch(sent[0].text,/私人內容|student@example/);
    assert.equal(sql.prepare('SELECT status FROM coaching_email_outbox').get().status,'sent');
  }finally{sql.close()}
});
test('未驗證、停權及非測試收件者均不寄信',async()=>{
  for(const change of ["UPDATE users SET email_verified=0 WHERE id='teacher'","UPDATE users SET active=0 WHERE id='teacher'","UPDATE users SET email='other@example.test' WHERE id='teacher'","UPDATE users SET role='student' WHERE id='teacher'"]){
    const {sql,db}=fixture();try{sql.exec(change);let calls=0;await processCoachingEmails(db,env(async()=>{calls++}),100);assert.equal(calls,0);assert.equal(sql.prepare('SELECT status FROM coaching_email_outbox').get().status,'blocked')}finally{sql.close()}
  }
});
test('明確限流可延後重試；結果不明與逾期處理中不自動重寄',async()=>{
  {const {sql,db}=fixture();try{let calls=0;const config=env(async()=>{calls++;if(calls===1)throw Object.assign(new Error('synthetic'),{code:'E_RATE_LIMIT_EXCEEDED'});return {messageId:'ok'}});await processCoachingEmails(db,config,100);assert.equal(sql.prepare('SELECT status FROM coaching_email_outbox').get().status,'pending');await processCoachingEmails(db,config,300099);assert.equal(calls,1);await processCoachingEmails(db,config,300100);assert.equal(calls,2);assert.equal(sql.prepare('SELECT status FROM coaching_email_outbox').get().status,'sent')}finally{sql.close()}}
  {const {sql,db}=fixture();try{let calls=0;const config=env(async()=>{calls++;throw Error('uncertain')});await processCoachingEmails(db,config,100);await processCoachingEmails(db,config,500000);assert.equal(calls,1);assert.equal(sql.prepare('SELECT status FROM coaching_email_outbox').get().status,'uncertain')}finally{sql.close()}}
  {const {sql,db}=fixture();try{let calls=0;const config=env(async()=>{calls++;throw Object.assign(new Error('rate'),{code:'E_RATE_LIMIT_EXCEEDED'})});for(const now of [100,300100,600100,900100])await processCoachingEmails(db,config,now);assert.equal(calls,3);assert.equal(sql.prepare('SELECT status FROM coaching_email_outbox').get().status,'failed')}finally{sql.close()}}
  {const {sql,db}=fixture();try{let calls=0;const config=env(async()=>{calls++;return {}});await processCoachingEmails(db,config,100);await processCoachingEmails(db,config,500000);assert.equal(calls,1);assert.equal(sql.prepare('SELECT status FROM coaching_email_outbox').get().status,'uncertain')}finally{sql.close()}}
  {const {sql,db}=fixture();try{sql.exec("UPDATE coaching_email_outbox SET status='sending',claim_token='crashed',lease_until=50");let calls=0;await processCoachingEmails(db,env(async()=>{calls++}),100);assert.equal(calls,0);assert.equal(sql.prepare('SELECT status FROM coaching_email_outbox').get().status,'uncertain')}finally{sql.close()}}
});
